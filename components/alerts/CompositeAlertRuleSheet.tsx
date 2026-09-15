"use client";

// DATADOG_IMPLT_2 O4 — a composite alert rule: fires when all (or any) of the rules you pick
// are firing. It runs no query of its own; its value is the number of member rules firing,
// read from their stored state, so the comparison is fixed by the choice of "all" or "any"
// and never asked for.
//
// Identity, timing, channels and behaviour are the shared rule pieces (`rule-shared`).

import { useMemo, useState } from "react";
import { Layers, Loader2, Search, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { isApiError } from "@/lib/api";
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
  fieldCls,
  lblCls,
  severityTone,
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

const stateTone: Record<string, string> = {
  ok: "border-emerald-500/60 text-emerald-500",
  warning: "border-amber-500/60 text-amber-500",
  pending: "border-amber-500/60 text-amber-500",
  firing: "border-destructive/60 text-destructive",
};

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
      toast.error(isApiError(err) ? err.message : "Preview failed");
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
      toast.error(isApiError(err) ? err.message : "Failed to save the alert rule");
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
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border/60 px-6 py-4 pr-12">
          <SheetTitle>{rule ? "Edit composite rule" : "New composite rule"}</SheetTitle>
          <SheetDescription>
            Fires when all — or any — of the rules you pick are firing. It watches their state, so it reacts as
            quickly as they are evaluated.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 grid gap-5 content-start">
          <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Checkout down and payments failing" />

          <div className="space-y-3 rounded-lg border border-border/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <Label className={lblCls}>Condition</Label>
                <p className="truncate text-[11px] font-mono text-muted-foreground/70">{summary}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 text-xs"
                onClick={() => runPreview(activeChannel)}
                disabled={previewRule.isPending || draft.ruleIds.length < 2}
              >
                {previewRule.isPending ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <Wand2 className="mr-1 h-3 w-3" />
                )}
                Evaluate now
              </Button>
            </div>

            <div className={fieldCls}>
              <Label className={lblCls}>Fire when</Label>
              <div className="flex gap-1">
                <Button size="sm" variant={draft.op === "and" ? "default" : "outline"} onClick={() => set({ op: "and" })}>
                  All of them are firing
                </Button>
                <Button size="sm" variant={draft.op === "or" ? "default" : "outline"} onClick={() => set({ op: "or" })}>
                  Any of them is firing
                </Button>
              </div>
            </div>

            <div className={fieldCls}>
              <Label className={lblCls}>Rules ({draft.ruleIds.length} picked)</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rules" className="h-8 pl-8 text-xs" />
              </div>
              <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-border/60 p-1">
                {rulesQuery.isLoading ? (
                  <p className="px-2 py-4 text-center text-xs text-muted-foreground">Loading rules…</p>
                ) : candidates.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                    No other rules yet — a composite combines rules that already exist.
                  </p>
                ) : (
                  candidates.map((r) => (
                    <label
                      key={r.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted/50",
                        draft.ruleIds.includes(r.id) && "bg-primary/10",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={draft.ruleIds.includes(r.id)}
                        onChange={() => toggle(r.id)}
                      />
                      <span className="flex-1 truncate">{r.name}</span>
                      {!r.enabled && (
                        <Badge variant="secondary" className="text-[10px]">
                          paused — never counts
                        </Badge>
                      )}
                      <Badge variant="outline" className={cn("text-[10px]", stateTone[r.state?.status] ?? "")}>
                        {r.state?.status ?? "ok"}
                      </Badge>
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

          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <Layers className="h-3 w-3" />
            Tagged
            <Badge variant="outline" className="h-5 border-border/60 text-[10px]">
              composite={draft.op}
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
