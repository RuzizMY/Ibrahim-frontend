"use client";

// DATADOG_IMPLT_2 O4 — a composite alert rule: fires when all (or any) of the rules you pick
// are firing. It runs no query of its own; its value is the number of member rules firing,
// read from their stored state, so the comparison is fixed by the choice of "all" or "any"
// and never asked for.
//
// Identity, timing, channels and behaviour are the shared rule pieces (`rule-shared`).

import { useMemo, useState } from "react";
import { Layers, Loader2, Search, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RuleSheet, RuleSheetContent } from "@/components/alerts/rule-sheet-frame";
import { cn } from "@/lib/utils";
import { Pill, StatusDot, StatusPill } from "@/components/ops";
import { apiErrorText } from "@/lib/api";
import { toast } from "@/components/api/toast";
import {
  useAlertRules,
  useCreateAlertRule,
  usePreviewAlertRule,
  useUpdateAlertRule,
} from "@/hooks/api/useAlerts";
import {
  compositeComparison,
  type AlertRule,
  type AlertRulePreview,
  type CreateAlertRuleInput,
} from "@/lib/api/endpoints/alerts";
import {
  RuleBehaviourEditor,
  RuleIdentityFields,
  RuleNotifyEditor,
  RulePreviewCard,
  RuleTimingFields,
  RuleTransitionsStrip,
  baseConditionExtras,
  baseDraftFromRule,
  baseDraftValid,
  baseRuleBody,
  RuleSectionHeader,
  fieldCls,
  lblCls,
  ruleStateStatus,
  sectionCls,
  severityStatus,
  useChannelSources,
  type BaseRuleDraft,
} from "@/components/alerts/rule-shared";

interface Draft extends BaseRuleDraft {
  ruleIds: string[];
  op: "and" | "or";
}

function draftFromRule(rule: AlertRule | null): Draft {
  const query = rule?.condition?.query;
  const composite = query?.kind === "composite" ? query : null;
  return {
    ...baseDraftFromRule(rule, { threshold: "1", severity: "critical" }),
    ruleIds: composite?.ruleIds ?? [],
    op: composite?.op ?? "and",
    // a count of rules has no scale to warn on
    warningEnabled: false,
    warningThreshold: "",
  };
}

export function CompositeAlertRuleSheet({
  open,
  onOpenChange,
  rule,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null when creating */
  rule: AlertRule | null;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule));
  const [q, setQ] = useState("");
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  const [activeChannel, setActiveChannel] = useState<number | null>(null);

  const rulesQuery = useAlertRules({ limit: 100 });
  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  // no reset effect: `AlertRuleSheetHost` mounts this sheet only while it is open, so every
  // open starts from `draftFromRule(rule)` above

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const needle = q.trim().toLowerCase();
  const candidates = useMemo(
    () =>
      (rulesQuery.data?.items ?? []).filter(
        (r) => r.id !== rule?.id && (!needle || r.name.toLowerCase().includes(needle)),
      ),
    [rulesQuery.data, rule?.id, needle],
  );

  const cmp = compositeComparison({ ruleIds: draft.ruleIds, op: draft.op });
  const canSave =
    baseDraftValid({ ...draft, threshold: String(cmp.threshold) }) &&
    draft.ruleIds.length >= 2 &&
    !create.isPending &&
    !update.isPending;

  const toggle = (id: string) =>
    set({ ruleIds: draft.ruleIds.includes(id) ? draft.ruleIds.filter((x) => x !== id) : [...draft.ruleIds, id] });

  function buildBody(): CreateAlertRuleInput {
    return {
      name: draft.name.trim(),
      description: draft.description.trim(),
      severity: draft.severity,
      enabled: draft.enabled,
      autoResolve: draft.autoResolve,
      condition: {
        ...baseConditionExtras(draft),
        query: { kind: "composite", ruleIds: draft.ruleIds, op: draft.op },
        ...cmp,
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      labels: { ...(rule?.labels ?? {}), composite: draft.op },
    };
  }

  async function runPreview(channelIndex: number | null) {
    if (draft.ruleIds.length < 2) {
      toast.error("Pick at least two rules.");
      return;
    }
    const template =
      channelIndex !== null ? draft.channels[channelIndex]?.template?.trim() || undefined : undefined;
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
  const summary =
    draft.ruleIds.length < 2
      ? "pick at least two rules"
      : `${draft.op === "and" ? "all" : "any"} of ${draft.ruleIds.length} rules firing${
          draft.forDuration !== "0s" ? ` for ${draft.forDuration}` : ""
        }`;

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit composite rule" : "New composite rule"}</SheetTitle>
          <SheetDescription>
            Fires when all — or any — of the rules you pick are firing. It watches their state, so it reacts as
            quickly as they are evaluated.
          </SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader
              title="Rule"
              meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>}
            />
            <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Checkout down and payments failing" />
          </div>

          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="composite"
              actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 text-xs"
                onClick={() => runPreview(activeChannel)}
                disabled={previewRule.isPending || draft.ruleIds.length < 2}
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
              {summary}
            </p>

            <div className={fieldCls}>
              <Label className={lblCls}>Fire when</Label>
              <div className="inline-flex flex-wrap gap-1 rounded-md border border-border bg-card p-0.5">
                {(
                  [
                    ["and", "All of them are firing"],
                    ["or", "Any of them is firing"],
                  ] as const
                ).map(([op, label]) => (
                  <button
                    key={op}
                    type="button"
                    aria-pressed={draft.op === op}
                    onClick={() => set({ op })}
                    className={cn(
                      "rounded px-2.5 py-1 text-xs transition-colors duration-200",
                      draft.op === op ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className={fieldCls}>
              <Label className={lblCls}>Rules ({draft.ruleIds.length} picked)</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rules" className="h-8 pl-8 text-xs" />
              </div>
              <div className="max-h-64 overflow-y-auto rounded-md border border-border bg-card p-1">
                {rulesQuery.isLoading ? (
                  <p className="px-2 py-4 text-center text-xs text-fg-subtle">Loading rules…</p>
                ) : candidates.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-fg-subtle">
                    No other rules yet — a composite combines rules that already exist.
                  </p>
                ) : (
                  candidates.map((r) => (
                    <label
                      key={r.id}
                      className={cn(
                        "flex h-9 cursor-pointer items-center gap-3 rounded-md px-2 text-xs transition-colors duration-200 hover:bg-elev-3",
                        draft.ruleIds.includes(r.id) && "bg-elev-3",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="size-3.5 shrink-0 accent-primary"
                        checked={draft.ruleIds.includes(r.id)}
                        onChange={() => toggle(r.id)}
                      />
                      <StatusDot status={ruleStateStatus(r.state?.status ?? "ok")} />
                      <span
                        className={cn(
                          "min-w-0 truncate tabular-nums",
                          draft.ruleIds.includes(r.id) ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {r.name}
                      </span>
                      <span className="hidden shrink-0 tabular-nums text-[11px] text-fg-subtle sm:inline">
                        {r.condition?.query?.kind ?? "metric"}
                      </span>
                      {!r.enabled && (
                        <Pill className="shrink-0 py-0 tabular-nums text-[11px]">paused — never counts</Pill>
                      )}
                      <StatusPill
                        status={ruleStateStatus(r.state?.status ?? "ok")}
                        className="ml-auto w-[74px] justify-center"
                      >
                        {r.state?.status ?? "ok"}
                      </StatusPill>
                    </label>
                  ))
                )}
              </div>
            </div>

            <RuleTimingFields draft={draft} onChange={set} />

            {preview && (
              <RulePreviewCard
                preview={preview}
                channelLabel={
                  activeChannel !== null ? channelSources.name(draft.channels[activeChannel]?.sourceId ?? "") : null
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
            autoResolveLabel="Auto-resolve when the combination stops holding"
          />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Layers className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">composite={draft.op}</Pill>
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
