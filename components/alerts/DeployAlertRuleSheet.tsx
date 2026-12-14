"use client";

// An alert rule over application deployments: a deploy failed, was rolled back, or
// hung. The count comes from the deploy runner's own rows (`evaluateDeployCheck`), so a
// rule never disagrees with an app's Deployments page. Identity, timing, channels and
// behaviour are the shared rule pieces.

import { useState } from "react";
import { Loader2, Rocket, Wand2 } from "lucide-react";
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
import type { AlertRule, AlertRulePreview, CreateAlertRuleInput, DeployAlertCheck, DeployAlertQuery } from "@/lib/api/endpoints/alerts";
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

const CHECKS: Record<DeployAlertCheck, { label: string; says: string }> = {
  failed: {
    label: "A deployment failed",
    says: "Counts deployments that ended failed or unhealthy inside the window. More than 0 = any failure.",
  },
  "rolled-back": {
    label: "A deployment was rolled back",
    says: "Counts deployments that were rolled back inside the window, by hand or automatically.",
  },
  stuck: {
    label: "A deployment is stuck",
    says: "Counts deployments still pending or in progress after the time below. Counted until they finish.",
  },
};

const WINDOWS = ["15m", "1h", "6h", "24h"];
const WINDOW_LABEL: Record<string, string> = { "15m": "15 minutes", "1h": "hour", "6h": "6 hours", "24h": "24 hours" };
const ENVS = ["production", "staging", "dev"] as const;
const ANY = "__any__";

interface Draft extends BaseRuleDraft {
  check: DeployAlertCheck;
  appId: string;
  environment: string;
  window: string;
  stuckMinutes: string;
}

export interface DeployAlertPreset {
  appId?: string;
  appName?: string;
}

function draftFromRule(rule: AlertRule | null, preset: DeployAlertPreset | undefined): Draft {
  const q = rule?.condition?.query;
  const d = q?.kind === "deploy" ? q : null;
  return {
    ...baseDraftFromRule(rule, {
      threshold: "0",
      severity: "critical",
      // a failure is news at once — no reason to wait a minute to be told
      evaluateEvery: "1m",
      name: preset?.appName ? `${preset.appName} deployment failed` : undefined,
    }),
    check: d?.check ?? "failed",
    appId: d?.appId ?? preset?.appId ?? "",
    environment: d?.environment ?? "",
    window: d?.window ?? "1h",
    stuckMinutes: String(d?.stuckMinutes ?? 30),
    warningEnabled: false,
    warningThreshold: "",
  };
}

export function DeployAlertRuleSheet({
  open,
  onOpenChange,
  rule,
  preset,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule: AlertRule | null;
  preset?: DeployAlertPreset;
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
  const stuck = Number(draft.stuckMinutes);
  const stuckOk = draft.check !== "stuck" || (Number.isInteger(stuck) && stuck >= 5 && stuck <= 1440);
  const canSave = baseDraftValid(draft) && stuckOk && !create.isPending && !update.isPending;

  function buildBody(): CreateAlertRuleInput {
    const query: DeployAlertQuery = {
      kind: "deploy",
      check: draft.check,
      ...(draft.appId ? { appId: draft.appId } : {}),
      ...(draft.environment ? { environment: draft.environment as DeployAlertQuery["environment"] } : {}),
      ...(draft.check === "stuck" ? { stuckMinutes: stuck } : { window: draft.window }),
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
        operator: ">",
        threshold: Number(draft.threshold),
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      labels: {
        ...(rule?.labels ?? {}),
        deploy: draft.check,
        ...(app ? { app: app.name } : {}),
        ...(draft.environment ? { environment: draft.environment } : {}),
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

  const subject = `${app ? app.name : "any application"}${draft.environment ? ` in ${draft.environment}` : ""}`;
  const summary =
    draft.check === "stuck"
      ? `deployments of ${subject} running longer than ${draft.stuckMinutes || "?"} min > ${draft.threshold || "?"}`
      : `${draft.check === "failed" ? "failed" : "rolled-back"} deployments of ${subject} in the last ${WINDOW_LABEL[draft.window] ?? draft.window} > ${draft.threshold || "?"}`;

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit deployment rule" : "New deployment rule"}</SheetTitle>
          <SheetDescription>Fires when an application deployment fails, is rolled back or hangs.</SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader title="Rule" meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>} />
            <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Production deployment failed" />
          </div>

          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="Deployments"
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0 text-xs"
                  onClick={() => runPreview(activeChannel)}
                  disabled={previewRule.isPending}
                >
                  {previewRule.isPending ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Wand2 className="mr-1 size-3" />}
                  Evaluate now
                </Button>
              }
            />
            <p className="truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 tabular-nums text-xs text-muted-foreground">{summary}</p>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Application</Label>
                <Select value={draft.appId || ANY} onValueChange={(v) => set({ appId: !v || v === ANY ? "" : v })}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>
                      {(v: string) => (v === ANY ? "Every application" : (apps.find((a) => a.id === v)?.name ?? preset?.appName ?? "An application"))}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY} className="text-xs">
                      Every application
                    </SelectItem>
                    {apps.map((a) => (
                      <SelectItem key={a.id} value={a.id} className="text-xs">
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={fieldCls}>
                <Label className={lblCls}>Environment</Label>
                <Select value={draft.environment || ANY} onValueChange={(v) => set({ environment: !v || v === ANY ? "" : v })}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>{(v: string) => (v === ANY ? "Every environment" : v)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY} className="text-xs">
                      Every environment
                    </SelectItem>
                    {ENVS.map((e) => (
                      <SelectItem key={e} value={e} className="text-xs">
                        {e}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className={fieldCls}>
              <Label className={lblCls}>Fire when</Label>
              <Select value={draft.check} onValueChange={(v) => set({ check: (v ?? "failed") as DeployAlertCheck })}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>{(v: DeployAlertCheck) => CHECKS[v]?.label ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CHECKS) as DeployAlertCheck[]).map((c) => (
                    <SelectItem key={c} value={c} className="text-xs">
                      {CHECKS[c].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">{meta.says}</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>More than</Label>
                <div className="flex items-center gap-2">
                  <Input className="h-8 text-xs tabular-nums" inputMode="numeric" value={draft.threshold} onChange={(e) => set({ threshold: e.target.value })} />
                  <span className="shrink-0 text-xs text-fg-subtle">deployments</span>
                </div>
              </div>
              {draft.check === "stuck" ? (
                <div className={fieldCls}>
                  <Label className={lblCls}>Running longer than</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      className="h-8 text-xs tabular-nums"
                      inputMode="numeric"
                      value={draft.stuckMinutes}
                      onChange={(e) => set({ stuckMinutes: e.target.value })}
                      aria-invalid={!stuckOk}
                    />
                    <span className="shrink-0 text-xs text-fg-subtle">minutes</span>
                  </div>
                  {!stuckOk && <p className="text-[11px] text-error">Between 5 and 1440 minutes.</p>}
                </div>
              ) : (
                <div className={fieldCls}>
                  <Label className={lblCls}>Over the last</Label>
                  <Select value={draft.window} onValueChange={(v) => set({ window: v ?? "1h" })}>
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
                </div>
              )}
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
          <RuleBehaviourEditor draft={draft} onChange={set} autoResolveLabel="Auto-resolve once the failure is out of the window" />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Rocket className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">deploy={draft.check}</Pill>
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
