"use client";

// A Kubernetes alert rule (PLAN_5 K3) with the shared rule pieces — channels, escalation,
// incidents — so a crashloop or an unavailable replica reaches Slack / Telegram / email
// like any other rule. The check reads the platform's own cluster health and resource
// cache and answers with a COUNT of offending objects: `> 0` means "any".

import { useState } from "react";
import { Container, Loader2, Wand2 } from "lucide-react";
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
import { useClusters, useK8sMeta } from "@/hooks/api/useK8s";
import type { AlertRule, AlertRulePreview, CreateAlertRuleInput, K8sAlertQuery } from "@/lib/api/endpoints/alerts";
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

/** What each check counts, in the words an operator would use. */
export const K8S_CHECK_COPY: Record<string, { label: string; counts: string; scope: "cluster" | "object" }> = {
  "cluster-unreachable": {
    label: "Cluster unreachable",
    counts: "clusters that failed their probe, or have not been probed recently",
    scope: "cluster",
  },
  "node-not-ready": { label: "Nodes not ready", counts: "nodes reporting NotReady", scope: "cluster" },
  crashloop: { label: "Crashlooping pods", counts: "pods in CrashLoopBackOff", scope: "object" },
  "pod-status": {
    label: "Pods failing (image pull, OOMKilled, evicted…)",
    counts: "pods in ImagePullBackOff, ErrImagePull, CreateContainerConfigError, OOMKilled or Evicted",
    scope: "object",
  },
  "pod-restarts": {
    label: "Pod restarts",
    counts: "pods whose cumulative restart count crossed the bar (not a rate — the cache holds one sample)",
    scope: "object",
  },
  "pods-pending": { label: "Pods pending", counts: "pods stuck in Pending", scope: "object" },
  "replicas-unavailable": {
    label: "Replicas unavailable",
    counts: "deployments, statefulsets and daemonsets with fewer ready than desired",
    scope: "object",
  },
  "pvc-unbound": {
    label: "PVCs unbound",
    counts: "persistent volume claims that are not Bound",
    scope: "object",
  },
  "cert-expiry": { label: "Certificates expiring", counts: "cert-manager Certificates expiring inside the window", scope: "object" },
  "version-below": {
    label: "Version below floor",
    counts: "clusters running below the version floor, or whose version is unknown",
    scope: "cluster",
  },
};

const FLEET = "__fleet__";

interface Draft extends BaseRuleDraft {
  check: string;
  clusterId: string;
  namespace: string;
  minRestarts: string;
  withinDays: string;
  minVersion: string;
}

export interface K8sAlertPreset {
  clusterId?: string;
  clusterName?: string;
}

function draftFromRule(rule: AlertRule | null, preset: K8sAlertPreset | undefined): Draft {
  const q = rule?.condition?.query;
  const k = q?.kind === "k8s" ? q : null;
  return {
    ...baseDraftFromRule(rule, { threshold: "0", severity: "warning" }),
    check: k?.check ?? "crashloop",
    clusterId: k?.clusterId ?? preset?.clusterId ?? "",
    namespace: k?.namespace ?? "",
    minRestarts: String(k?.minRestarts ?? 5),
    withinDays: String(k?.withinDays ?? 14),
    minVersion: k?.minVersion ?? "1.28",
    forDuration: rule?.condition?.forDuration ?? "2m",
    warningEnabled: false,
    warningThreshold: "",
  };
}

export function K8sAlertRuleSheet({
  open,
  onOpenChange,
  rule,
  preset,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule: AlertRule | null;
  preset?: K8sAlertPreset;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule, preset));
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  const [activeChannel, setActiveChannel] = useState<number | null>(null);
  const meta = useK8sMeta();
  const clusters = useClusters().data?.items ?? [];
  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const checks = meta.data?.alertChecks ?? Object.keys(K8S_CHECK_COPY);
  const copy = K8S_CHECK_COPY[draft.check];
  const objectScoped = copy?.scope !== "cluster";
  const cluster = clusters.find((c) => c.id === draft.clusterId);
  const versionOk = draft.check !== "version-below" || /^v?\d+\.\d+(\.\d+)?$/.test(draft.minVersion.trim());
  const canSave = baseDraftValid(draft) && versionOk && !create.isPending && !update.isPending;

  function buildBody(): CreateAlertRuleInput {
    const query: K8sAlertQuery = {
      kind: "k8s",
      check: draft.check,
      ...(draft.clusterId ? { clusterId: draft.clusterId } : {}),
      ...(objectScoped && draft.namespace.trim() ? { namespace: draft.namespace.trim() } : {}),
      ...(draft.check === "pod-restarts" ? { minRestarts: Math.max(1, Number(draft.minRestarts) || 5) } : {}),
      ...(draft.check === "cert-expiry" ? { withinDays: Math.max(1, Number(draft.withinDays) || 14) } : {}),
      ...(draft.check === "version-below" ? { minVersion: draft.minVersion.trim() } : {}),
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
        source: "kubernetes",
        check: draft.check,
        ...(cluster ? { cluster: cluster.name } : {}),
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

  const scope = `${cluster ? cluster.name : "the whole fleet"}${objectScoped && draft.namespace.trim() ? ` · ${draft.namespace.trim()}` : ""}`;
  const summary = `${(copy?.label ?? draft.check).toLowerCase()} on ${scope} ${draft.operator} ${draft.threshold || "?"}`;

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit Kubernetes rule" : "New Kubernetes rule"}</SheetTitle>
          <SheetDescription>Fires when pods crash, replicas go missing, nodes or clusters go down.</SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader title="Rule" meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>} />
            <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Pods crashlooping in production" />
          </div>

          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="Kubernetes"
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

            <div className={fieldCls}>
              <Label className={lblCls}>Fire when</Label>
              <Select value={draft.check} onValueChange={(v) => set({ check: v ?? "crashloop" })}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>{(v: string) => K8S_CHECK_COPY[v]?.label ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {checks.map((c) => (
                    <SelectItem key={c} value={c} className="text-xs">
                      {K8S_CHECK_COPY[c]?.label ?? c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {copy && <p className="text-[11px] text-fg-subtle">Counts {copy.counts}.</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Cluster</Label>
                <Select value={draft.clusterId || FLEET} onValueChange={(v) => set({ clusterId: !v || v === FLEET ? "" : v })}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>
                      {(v: string) => (v === FLEET ? "Whole fleet" : (clusters.find((c) => c.id === v)?.name ?? preset?.clusterName ?? "A cluster"))}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={FLEET} className="text-xs">
                      Whole fleet
                    </SelectItem>
                    {clusters.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {objectScoped && (
                <div className={fieldCls}>
                  <Label className={lblCls}>Namespace</Label>
                  <Input className="h-8 text-xs" value={draft.namespace} onChange={(e) => set({ namespace: e.target.value })} placeholder="all — or team-*" />
                </div>
              )}
            </div>

            {(draft.check === "pod-restarts" || draft.check === "cert-expiry" || draft.check === "version-below") && (
              <div className="grid grid-cols-2 gap-3">
                {draft.check === "pod-restarts" && (
                  <div className={fieldCls}>
                    <Label className={lblCls}>Restarts per pod</Label>
                    <Input className="h-8 text-xs tabular-nums" inputMode="numeric" value={draft.minRestarts} onChange={(e) => set({ minRestarts: e.target.value })} />
                  </div>
                )}
                {draft.check === "cert-expiry" && (
                  <div className={fieldCls}>
                    <Label className={lblCls}>Expiring within (days)</Label>
                    <Input className="h-8 text-xs tabular-nums" inputMode="numeric" value={draft.withinDays} onChange={(e) => set({ withinDays: e.target.value })} />
                  </div>
                )}
                {draft.check === "version-below" && (
                  <div className={fieldCls}>
                    <Label className={lblCls}>Version floor</Label>
                    <Input className="h-8 text-xs" value={draft.minVersion} onChange={(e) => set({ minVersion: e.target.value })} placeholder="1.28" aria-invalid={!versionOk} />
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>More than</Label>
                <div className="flex items-center gap-2">
                  <Input
                    className="h-8 text-xs tabular-nums"
                    inputMode="numeric"
                    value={draft.threshold}
                    onChange={(e) => set({ threshold: e.target.value, operator: ">" })}
                  />
                  <span className="shrink-0 text-xs text-fg-subtle">{copy?.scope === "cluster" ? "clusters / nodes" : "objects"}</span>
                </div>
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
          <RuleBehaviourEditor draft={draft} onChange={set} autoResolveLabel="Auto-resolve when the count is back within the limit" />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Container className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">check={draft.check}</Pill>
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
