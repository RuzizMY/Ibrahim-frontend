"use client";

// docs/BARE_HOST.md BK — an alert rule over host backups: a policy has gone too long
// without a good backup, or runs keep failing. The numbers come from the backup rows
// themselves (`evaluateBackupCheck`), so a rule never disagrees with the node's Backups
// page. Identity, timing, channels and behaviour are the shared rule pieces.

import { useState } from "react";
import { Archive, Loader2, Wand2 } from "lucide-react";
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
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useNodeBackups } from "@/hooks/api/useBackups";
import type { AlertRule, AlertRulePreview, BackupAlertCheck, CreateAlertRuleInput } from "@/lib/api/endpoints/alerts";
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

const CHECKS: Record<BackupAlertCheck, { label: string; unit: string; threshold: string; says: string }> = {
  "hours-since-success": {
    label: "Last good backup is older than",
    unit: "hours",
    threshold: "26",
    says: "With several policies, the OLDEST last good backup counts — one stale policy is enough. A policy that never succeeded counts from when it was created. No enabled policy matching is an evaluation error, never 0.",
  },
  "failed-runs": {
    label: "Failed backup runs are more than",
    unit: "runs",
    threshold: "0",
    says: "Counts runs that ended failed inside the window. A quiet window is a real 0.",
  },
};

const WINDOWS = ["6h", "24h", "72h", "168h"];
const WINDOW_LABEL: Record<string, string> = { "6h": "6 hours", "24h": "24 hours", "72h": "3 days", "168h": "7 days" };
const ANY = "__any__";

interface Draft extends BaseRuleDraft {
  check: BackupAlertCheck;
  nodeId: string;
  policyId: string;
  window: string;
}

export interface BackupAlertPreset {
  nodeId?: string;
  policyId?: string;
  policyName?: string;
}

function draftFromRule(rule: AlertRule | null, preset: BackupAlertPreset | undefined): Draft {
  const q = rule?.condition?.query;
  const b = q?.kind === "backup" ? q : null;
  const check = b?.check ?? "hours-since-success";
  return {
    ...baseDraftFromRule(rule, {
      threshold: CHECKS[check].threshold,
      severity: "warning",
      name: preset?.policyName ? `${preset.policyName} backup is overdue` : undefined,
    }),
    check,
    nodeId: b?.nodeId ?? preset?.nodeId ?? "",
    policyId: b?.policyId ?? preset?.policyId ?? "",
    window: b?.window ?? "24h",
    warningEnabled: false,
    warningThreshold: "",
  };
}

export function BackupAlertRuleSheet({
  open,
  onOpenChange,
  rule,
  preset,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule: AlertRule | null;
  preset?: BackupAlertPreset;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule, preset));
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  const [activeChannel, setActiveChannel] = useState<number | null>(null);
  const nodes = useInfraNodes({ limit: 200 }).data?.items ?? [];
  const policies = useNodeBackups(draft.nodeId).data?.policies ?? [];
  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const meta = CHECKS[draft.check];
  const node = nodes.find((n) => n.id === draft.nodeId);
  const policy = policies.find((p) => p.id === draft.policyId);
  const canSave = baseDraftValid(draft) && !create.isPending && !update.isPending;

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
          kind: "backup",
          check: draft.check,
          ...(draft.nodeId ? { nodeId: draft.nodeId } : {}),
          ...(draft.nodeId && draft.policyId ? { policyId: draft.policyId } : {}),
          ...(draft.check === "failed-runs" ? { window: draft.window } : {}),
        },
        operator: ">",
        threshold: Number(draft.threshold),
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      labels: {
        ...(rule?.labels ?? {}),
        backup: draft.check,
        ...(node ? { node: node.name } : {}),
        ...(policy ? { policy: policy.name } : {}),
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

  const subject = policy ? `policy ${policy.name} on ${node?.name ?? "this node"}` : node ? `every policy on ${node.name}` : "every backup policy";
  const summary =
    `${meta.label.toLowerCase()} ${draft.threshold || "?"} ${meta.unit} — ${subject}` +
    (draft.check === "failed-runs" ? `, last ${WINDOW_LABEL[draft.window] ?? draft.window}` : "");

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit backup rule" : "New backup rule"}</SheetTitle>
          <SheetDescription>Fires when a host’s backups go stale or keep failing.</SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader title="Rule" meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>} />
            <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Shop database backup is overdue" />
          </div>

          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="Backups"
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
                <Label className={lblCls}>Node</Label>
                <Select value={draft.nodeId || ANY} onValueChange={(v) => set({ nodeId: !v || v === ANY ? "" : v, policyId: "" })}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>{(v: string) => (v === ANY ? "Every node" : (nodes.find((n) => n.id === v)?.name ?? "A node that no longer exists"))}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY} className="text-xs">
                      Every node
                    </SelectItem>
                    {nodes.map((n) => (
                      <SelectItem key={n.id} value={n.id} className="text-xs">
                        {n.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={fieldCls}>
                <Label className={lblCls}>Policy</Label>
                <Select value={draft.policyId || ANY} onValueChange={(v) => set({ policyId: !v || v === ANY ? "" : v })} disabled={!draft.nodeId}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>
                      {(v: string) =>
                        v === ANY ? (draft.nodeId ? "Every policy" : "Pick a node first") : (policies.find((p) => p.id === v)?.name ?? preset?.policyName ?? "A policy")
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY} className="text-xs">
                      Every policy
                    </SelectItem>
                    {policies.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className={fieldCls}>
              <Label className={lblCls}>Fire when</Label>
              <Select
                value={draft.check}
                onValueChange={(v) => {
                  const check = (v ?? "hours-since-success") as BackupAlertCheck;
                  set({ check, threshold: CHECKS[check].threshold });
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>{(v: BackupAlertCheck) => CHECKS[v]?.label ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CHECKS) as BackupAlertCheck[]).map((c) => (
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
                  <Input className="h-8 text-xs tabular-nums" inputMode="decimal" value={draft.threshold} onChange={(e) => set({ threshold: e.target.value })} />
                  <span className="shrink-0 text-xs text-fg-subtle">{meta.unit}</span>
                </div>
              </div>
              {draft.check === "failed-runs" && (
                <div className={fieldCls}>
                  <Label className={lblCls}>Over the last</Label>
                  <Select value={draft.window} onValueChange={(v) => set({ window: v ?? "24h" })}>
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
          <RuleBehaviourEditor draft={draft} onChange={set} autoResolveLabel="Auto-resolve when backups are back within the limit" />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Archive className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">backup={draft.check}</Pill>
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
