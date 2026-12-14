"use client";

// docs/ANALYTICS.md R5 — an alert rule over one application's real users: the share of
// sessions that hit an error, error count, a Web Vital's p75, or traffic falling against the
// window before. Read from `ibrahim-rum*` by the same store the Real users screens draw from
// (`evaluateRumCheck`). A window too thin to measure is "no answer", never 0%. Identity,
// timing, channels and behaviour are the shared rule pieces.

import { useState } from "react";
import { Loader2, MonitorSmartphone, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RuleSheet, RuleSheetContent } from "@/components/alerts/rule-sheet-frame";
import { Pill, StatusPill } from "@/components/ops";
import { apiErrorText } from "@/lib/api";
import { toast } from "@/components/api/toast";
import { useCreateAlertRule, usePreviewAlertRule, useUpdateAlertRule } from "@/hooks/api/useAlerts";
import { useApplications } from "@/hooks/api/useApplications";
import type {
  AlertRule,
  AlertRulePreview,
  CreateAlertRuleInput,
  RumAlertCheck,
  RumAlertQuery,
  RumAlertVital,
} from "@/lib/api/endpoints/alerts";
import {
  RuleBehaviourEditor,
  RuleIdentityFields,
  RuleNotifyEditor,
  RulePreviewCard,
  RuleSectionHeader,
  RuleThresholdFields,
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

const CHECKS: Record<RumAlertCheck, { label: string; says: string; unit: (v: RumAlertVital) => string; threshold: string }> = {
  "error-rate": {
    label: "Sessions hitting an error",
    says: "The share of real-user sessions in the window that saw a JavaScript error, 0–100. Too few sessions is no answer, never 0%.",
    unit: () => "% of sessions",
    threshold: "5",
  },
  errors: {
    label: "Errors",
    says: "JavaScript errors real users hit in the window. 0 is a real answer.",
    unit: () => "errors",
    threshold: "50",
  },
  "vital-p75": {
    label: "A Web Vital got slow",
    says: "The 75th percentile of one Web Vital — the number Google's thresholds are written against.",
    unit: (v) => (v === "CLS" ? "CLS (unitless)" : "milliseconds"),
    threshold: "4000",
  },
  "sessions-drop": {
    label: "Traffic dropped",
    says: "How much fewer sessions than the window before, in % (60 = 60% fewer). An empty window before is no answer.",
    unit: () => "% fewer sessions",
    threshold: "50",
  },
};

const VITALS: Record<RumAlertVital, string> = {
  LCP: "LCP — largest paint",
  INP: "INP — interaction delay",
  CLS: "CLS — layout shift",
  FCP: "FCP — first paint",
  TTFB: "TTFB — first byte",
};
const VITAL_DEFAULT: Record<RumAlertVital, string> = { LCP: "4000", INP: "500", CLS: "0.25", FCP: "3000", TTFB: "1800" };

const WINDOWS = ["5m", "15m", "1h", "6h", "24h"];
const WINDOW_LABEL: Record<string, string> = { "5m": "5 minutes", "15m": "15 minutes", "1h": "hour", "6h": "6 hours", "24h": "24 hours" };

interface Draft extends BaseRuleDraft {
  check: RumAlertCheck;
  appId: string;
  env: string;
  version: string;
  vital: RumAlertVital;
  window: string;
  minSessions: string;
}

export interface RumAlertPreset {
  appId?: string;
  appName?: string;
  check?: RumAlertCheck;
  env?: string;
}

function draftFromRule(rule: AlertRule | null, preset: RumAlertPreset | undefined): Draft {
  const q = rule?.condition?.query;
  const r = q?.kind === "rum" ? q : null;
  const check = r?.check ?? preset?.check ?? "error-rate";
  return {
    ...baseDraftFromRule(rule, {
      threshold: CHECKS[check].threshold,
      severity: "warning",
      evaluateEvery: "1m",
      name: preset?.appName ? `${preset.appName}: real users hitting errors` : undefined,
    }),
    check,
    appId: r?.appId ?? preset?.appId ?? "",
    env: r?.env ?? preset?.env ?? "",
    version: r?.version ?? "",
    vital: r?.vital ?? "LCP",
    window: r?.window ?? "15m",
    minSessions: String(r?.minSessions ?? 20),
  };
}

export function RumAlertRuleSheet({
  open,
  onOpenChange,
  rule,
  preset,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule: AlertRule | null;
  preset?: RumAlertPreset;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule, preset));
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  const [activeChannel, setActiveChannel] = useState<number | null>(null);
  const apps = useApplications({ limit: 200 }).data?.items ?? [];
  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const meta = CHECKS[draft.check];
  const app = apps.find((a) => a.id === draft.appId);
  const minSessions = Number(draft.minSessions);
  const minOk = draft.check !== "error-rate" || (Number.isInteger(minSessions) && minSessions >= 1 && minSessions <= 100_000);
  const canSave = baseDraftValid(draft) && !!draft.appId && minOk && !create.isPending && !update.isPending;

  function pickCheck(check: RumAlertCheck) {
    // a threshold typed for one check is a different number on another — reset it
    set({ check, threshold: check === "vital-p75" ? VITAL_DEFAULT[draft.vital] : CHECKS[check].threshold, warningEnabled: false, warningThreshold: "" });
  }

  function buildBody(): CreateAlertRuleInput {
    const query: RumAlertQuery = {
      kind: "rum",
      check: draft.check,
      appId: draft.appId,
      window: draft.window,
      ...(draft.env.trim() ? { env: draft.env.trim() } : {}),
      ...(draft.version.trim() ? { version: draft.version.trim() } : {}),
      ...(draft.check === "vital-p75" ? { vital: draft.vital } : {}),
      ...(draft.check === "error-rate" ? { minSessions } : {}),
    };
    return {
      name: draft.name.trim(),
      description: draft.description.trim(),
      severity: draft.severity,
      enabled: draft.enabled,
      autoResolve: draft.autoResolve,
      condition: {
        ...baseConditionExtras(draft),
        query,
        operator: draft.operator,
        threshold: Number(draft.threshold),
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      labels: {
        ...(rule?.labels ?? {}),
        rum: draft.check,
        ...(app ? { app: app.name } : {}),
        ...(draft.env.trim() ? { environment: draft.env.trim() } : {}),
      },
    };
  }

  async function runPreview(channelIndex: number | null) {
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

  const what =
    draft.check === "vital-p75"
      ? `${draft.vital} p75`
      : draft.check === "error-rate"
        ? "% of sessions with an error"
        : draft.check === "errors"
          ? "errors"
          : "% drop in sessions";
  const summary = `${what} for ${app?.name ?? preset?.appName ?? "an application"}${draft.env.trim() ? ` (${draft.env.trim()})` : ""} over the last ${
    WINDOW_LABEL[draft.window] ?? draft.window
  } ${draft.operator} ${draft.threshold || "?"}`;

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit real-user rule" : "New real-user rule"}</SheetTitle>
          <SheetDescription>Fires on what real visitors of one application experienced — errors, slow pages, traffic falling away.</SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader title="Rule" meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>} />
            <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Checkout: real users hitting errors" />
          </div>

          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="Real users"
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0 text-xs"
                  onClick={() => runPreview(activeChannel)}
                  disabled={previewRule.isPending || !draft.appId}
                >
                  {previewRule.isPending ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Wand2 className="mr-1 size-3" />}
                  Evaluate now
                </Button>
              }
            />
            <p className="truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 tabular-nums text-xs text-muted-foreground">{summary}</p>

            <div className={fieldCls}>
              <Label className={lblCls}>Application</Label>
              <Select value={draft.appId || null} onValueChange={(v) => set({ appId: v ?? "" })}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Pick an application">
                    {(v: string) => apps.find((a) => a.id === v)?.name ?? preset?.appName ?? "An application"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {apps.map((a) => (
                    <SelectItem key={a.id} value={a.id} className="text-xs">
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className={fieldCls}>
              <Label className={lblCls}>Fire when</Label>
              <Select value={draft.check} onValueChange={(v) => pickCheck((v ?? "error-rate") as RumAlertCheck)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>{(v: RumAlertCheck) => CHECKS[v]?.label ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CHECKS) as RumAlertCheck[]).map((c) => (
                    <SelectItem key={c} value={c} className="text-xs">
                      {CHECKS[c].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">{meta.says}</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {draft.check === "vital-p75" && (
                <div className={fieldCls}>
                  <Label className={lblCls}>Vital</Label>
                  <Select
                    value={draft.vital}
                    onValueChange={(v) => {
                      const vital = (v ?? "LCP") as RumAlertVital;
                      set({ vital, threshold: VITAL_DEFAULT[vital], warningEnabled: false, warningThreshold: "" });
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue>{(v: RumAlertVital) => VITALS[v] ?? v}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(VITALS) as RumAlertVital[]).map((v) => (
                        <SelectItem key={v} value={v} className="text-xs">
                          {VITALS[v]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className={fieldCls}>
                <Label className={lblCls}>Over the last</Label>
                <Select value={draft.window} onValueChange={(v) => set({ window: v ?? "15m" })}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>{(v: string) => WINDOW_LABEL[v] ?? v}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {WINDOWS.map((w) => (
                      <SelectItem key={w} value={w} className="text-xs">
                        {WINDOW_LABEL[w]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {draft.check === "sessions-drop" && (
                  <p className="text-[11px] text-fg-subtle">Compared with the {WINDOW_LABEL[draft.window] ?? draft.window} before it.</p>
                )}
              </div>
              {draft.check === "error-rate" && (
                <div className={fieldCls}>
                  <Label className={lblCls}>Only with at least</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      className="h-8 text-xs tabular-nums"
                      inputMode="numeric"
                      value={draft.minSessions}
                      onChange={(e) => set({ minSessions: e.target.value })}
                      aria-invalid={!minOk}
                    />
                    <span className="shrink-0 text-xs text-fg-subtle">sessions</span>
                  </div>
                  {!minOk && <p className="text-[11px] text-error">A whole number from 1.</p>}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <RuleThresholdFields draft={draft} onChange={set} unit={meta.unit(draft.vital)} allowWarning />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Environment (optional)</Label>
                <Input
                  className="h-8 text-xs"
                  value={draft.env}
                  placeholder="production"
                  onChange={(e) => set({ env: e.target.value })}
                />
                <p className="text-[11px] text-fg-subtle">As the snippet&apos;s data-env says it.</p>
              </div>
              <div className={fieldCls}>
                <Label className={lblCls}>Version (optional)</Label>
                <Input
                  className="h-8 text-xs"
                  value={draft.version}
                  placeholder="every version"
                  onChange={(e) => set({ version: e.target.value })}
                />
                <p className="text-[11px] text-fg-subtle">As the snippet&apos;s data-version says it.</p>
              </div>
            </div>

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
          <RuleBehaviourEditor draft={draft} onChange={set} autoResolveLabel="Auto-resolve when real users are back under the threshold" />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <MonitorSmartphone className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">rum={draft.check}</Pill>
            <StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>
          </div>
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t border-border px-4 py-4 sm:px-6">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button className="cta" onClick={save} disabled={!canSave}>
            {create.isPending || update.isPending ? "Saving…" : rule ? "Save rule" : "Create rule"}
          </Button>
        </SheetFooter>
      </RuleSheetContent>
    </RuleSheet>
  );
}
