"use client";

// Everything an alert rule editor needs that is NOT its condition.
//
// A rule is a condition plus a fixed remainder: identity, severity, the
// operator/threshold comparison, hold + evaluation timing, notification
// channels with their message templates, and escalation/behaviour. Only the
// condition differs between a metric rule, a log rule and a trace rule — so the
// remainder lives here once and each editor supplies its own condition block.
//
// Used by `components/observe/AlertRuleSheet.tsx` (metric) and
// `components/alerts/TelemetryAlertRuleSheet.tsx` (logs + traces).

import { useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, CheckCircle2, ChevronDown, History, Plus, Trash2 } from "lucide-react";
import { useAlertRuleTransitions } from "@/hooks/api/useAlerts";
import { cn } from "@/lib/utils";
import { useDataSources } from "@/hooks/api/useDataSources";
import {
  ALERT_OPERATORS,
  type AlertChannel,
  type AlertEscalation,
  type AlertOperator,
  type AlertRule,
  type AlertRulePreview,
} from "@/lib/api/endpoints/alerts";
import type { Severity } from "@/lib/api/types";
import {
  ALERT_TEMPLATE_PRESETS,
  ALERT_TEMPLATE_VARS,
  unknownVars,
} from "@/components/observe/alert-vars";

/** Connector types the API accepts as a notification channel. */
export const CHANNEL_TYPES = ["telegram", "slack", "teams", "whatsapp", "email_smtp", "resend", "bearer", "pagerduty"];

export const WINDOWS = ["1m", "5m", "15m", "30m", "1h", "6h"];
export const FOR_DURATIONS = ["0s", "1m", "2m", "5m", "10m", "15m"];
export const EVERY_DURATIONS = ["30s", "1m", "2m", "5m", "10m", "15m", "1h"];
export const SEVERITIES: Severity[] = ["critical", "warning", "info"];

export const severityTone: Record<Severity, string> = {
  critical: "border-destructive text-destructive",
  warning: "border-amber-500 text-amber-500",
  info: "border-primary text-primary",
};

export const fieldCls = "space-y-1.5";
export const lblCls = "text-xs font-semibold text-muted-foreground";

/** The half of a rule draft every editor shares. */
export interface BaseRuleDraft {
  name: string;
  description: string;
  severity: Severity;
  enabled: boolean;
  autoResolve: boolean;
  operator: AlertOperator;
  threshold: string;
  forDuration: string;
  evaluateEvery: string;
  channels: AlertChannel[];
  escalationEnabled: boolean;
  escalationAfterMinutes: string;
  escalationChannels: AlertChannel[];
  /** O4 — an earlier threshold that warns without creating an alert */
  warningEnabled: boolean;
  warningThreshold: string;
  /** O4 — open a support incident case when the rule fires */
  openIncident: boolean;
}

export function baseDraftFromRule(rule: AlertRule | null, defaults?: Partial<BaseRuleDraft>): BaseRuleDraft {
  return {
    name: rule?.name ?? defaults?.name ?? "",
    description: rule?.description ?? "",
    severity: rule?.severity ?? defaults?.severity ?? "warning",
    enabled: rule?.enabled ?? true,
    autoResolve: rule?.autoResolve ?? true,
    operator: rule?.condition?.operator ?? defaults?.operator ?? ">",
    threshold: rule ? String(rule.condition.threshold) : (defaults?.threshold ?? ""),
    forDuration: rule?.condition?.forDuration ?? "0s",
    evaluateEvery: rule?.condition?.evaluateEvery ?? defaults?.evaluateEvery ?? "1m",
    channels: rule?.channels?.map((c) => ({ ...c })) ?? [],
    escalationEnabled: !!rule?.escalation,
    escalationAfterMinutes: String(rule?.escalation?.afterMinutes ?? 15),
    escalationChannels: rule?.escalation?.channels?.map((c) => ({ ...c })) ?? [],
    warningEnabled: !!rule?.condition?.warning,
    warningThreshold: rule?.condition?.warning ? String(rule.condition.warning.threshold) : "",
    openIncident: !!rule?.condition?.openIncident,
  };
}

/** O4 — the condition keys every editor shares: spread into `condition`. */
export function baseConditionExtras(draft: BaseRuleDraft): {
  warning?: { threshold: number };
  openIncident?: boolean;
} {
  return {
    ...(draft.warningEnabled && draft.warningThreshold.trim() !== ""
      ? { warning: { threshold: Number(draft.warningThreshold) } }
      : {}),
    ...(draft.openIncident ? { openIncident: true } : {}),
  };
}

/**
 * Mirrors the API rule: the warning must be reached BEFORE the threshold, so it is below
 * it for > / >= and above it for < / <=, and "==" / "!=" have no before. Null = fine.
 */
export function warningProblem(draft: BaseRuleDraft): string | null {
  if (!draft.warningEnabled) return null;
  const w = Number(draft.warningThreshold);
  const t = Number(draft.threshold);
  if (draft.warningThreshold.trim() === "" || !Number.isFinite(w)) return "Enter a warning threshold.";
  if (draft.operator === "==" || draft.operator === "!=") return `"${draft.operator}" has no direction to warn before.`;
  if (!Number.isFinite(t)) return null;
  const rising = draft.operator === ">" || draft.operator === ">=";
  if (rising ? w >= t : w <= t) return `With "${draft.operator} ${t}" the warning must be ${rising ? "below" : "above"} ${t}.`;
  return null;
}

/** Channels + escalation, in the shape the API takes. */
export function baseRuleBody(draft: BaseRuleDraft): {
  channels: AlertChannel[];
  escalation: AlertEscalation | null;
} {
  const clean = (list: AlertChannel[]) =>
    list
      .filter((c) => c.sourceId)
      .map((c) => ({ sourceId: c.sourceId, ...(c.template?.trim() ? { template: c.template } : {}) }));
  return {
    channels: clean(draft.channels),
    escalation: draft.escalationEnabled
      ? {
          afterMinutes: Number(draft.escalationAfterMinutes) || 15,
          channels: clean(draft.escalationChannels),
        }
      : null,
  };
}

/** Every channel that is filled in points at a connector, escalation included. */
export function baseDraftValid(draft: BaseRuleDraft): boolean {
  const thresholdValue = Number(draft.threshold);
  return (
    draft.name.trim().length > 0 &&
    draft.threshold.trim() !== "" &&
    Number.isFinite(thresholdValue) &&
    draft.channels.every((c) => !!c.sourceId) &&
    warningProblem(draft) === null &&
    (!draft.escalationEnabled ||
      (draft.escalationChannels.length > 0 && draft.escalationChannels.every((c) => !!c.sourceId)))
  );
}

/** The notification connectors a rule may send through. */
export function useChannelSources() {
  const sourcesQuery = useDataSources({ limit: 100 });
  const items = useMemo(
    () => (sourcesQuery.data?.items ?? []).filter((s) => CHANNEL_TYPES.includes(s.type)),
    [sourcesQuery.data],
  );
  return {
    items,
    name: (id: string) => items.find((s) => s.id === id)?.name ?? "unknown connector",
  };
}

// ---- pieces ------------------------------------------------------------------------

export function RuleIdentityFields({
  draft,
  onChange,
  namePlaceholder = "Error rate above budget",
}: {
  draft: BaseRuleDraft;
  onChange: (patch: Partial<BaseRuleDraft>) => void;
  namePlaceholder?: string;
}) {
  return (
    <>
      <div className="grid grid-cols-3 gap-4">
        <div className={cn(fieldCls, "col-span-2")}>
          <Label className={lblCls}>Rule name</Label>
          <Input
            value={draft.name}
            placeholder={namePlaceholder}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </div>
        <div className={fieldCls}>
          <Label className={lblCls}>Severity</Label>
          <Select
            value={draft.severity}
            onValueChange={(v) => onChange({ severity: (v as Severity) ?? "warning" })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Severity" />
            </SelectTrigger>
            <SelectContent>
              {SEVERITIES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className={fieldCls}>
        <Label className={lblCls}>Description (optional)</Label>
        <Input
          value={draft.description}
          placeholder="What this rule watches and what to do about it"
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </div>
    </>
  );
}

/** "Is" + "Threshold" — two grid cells, so the caller owns the grid. */
export function RuleThresholdFields({
  draft,
  onChange,
  unit,
  allowWarning = false,
}: {
  draft: BaseRuleDraft;
  onChange: (patch: Partial<BaseRuleDraft>) => void;
  /** rendered under the threshold box — e.g. "%" or "ms" */
  unit?: string;
  /** O4 — the condition kind has a scale, so an earlier warning threshold means something */
  allowWarning?: boolean;
}) {
  const problem = allowWarning ? warningProblem(draft) : null;
  return (
    <>
      <div className={fieldCls}>
        <Label className={lblCls}>Is</Label>
        <Select
          value={draft.operator}
          onValueChange={(v) => onChange({ operator: (v as AlertOperator) ?? ">" })}
        >
          <SelectTrigger>
            <SelectValue placeholder="Operator" />
          </SelectTrigger>
          <SelectContent>
            {ALERT_OPERATORS.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className={fieldCls}>
        <Label className={lblCls}>Threshold</Label>
        <Input
          value={draft.threshold}
          inputMode="decimal"
          placeholder="100"
          onChange={(e) => onChange({ threshold: e.target.value })}
        />
        {unit && <p className="text-[11px] text-muted-foreground/70">{unit}</p>}
      </div>
      {allowWarning && (
        <div className={cn(fieldCls, "col-span-full")}>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              className="accent-primary"
              checked={draft.warningEnabled}
              onChange={(e) => onChange({ warningEnabled: e.target.checked })}
            />
            Warn earlier
            <span className="text-[11px] text-muted-foreground/70">
              — one heads-up through the same integrations; no alert is raised
            </span>
          </label>
          {draft.warningEnabled && (
            <div className="flex items-center gap-2 pl-6">
              <span className="text-xs text-muted-foreground">at {draft.operator}</span>
              <Input
                className="h-8 w-32 text-xs"
                value={draft.warningThreshold}
                inputMode="decimal"
                placeholder="80"
                onChange={(e) => onChange({ warningThreshold: e.target.value })}
              />
              {problem && <span className="text-[11px] text-amber-500">{problem}</span>}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** "Must hold for" + "Check every". */
export function RuleTimingFields({
  draft,
  onChange,
}: {
  draft: BaseRuleDraft;
  onChange: (patch: Partial<BaseRuleDraft>) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className={fieldCls}>
        <Label className={lblCls}>Must hold for</Label>
        <Select
          value={draft.forDuration}
          onValueChange={(v) => onChange({ forDuration: v ?? "0s" })}
        >
          <SelectTrigger>
            <SelectValue placeholder="For" />
          </SelectTrigger>
          <SelectContent>
            {FOR_DURATIONS.map((d) => (
              <SelectItem key={d} value={d}>
                {d === "0s" ? "fire immediately" : d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className={fieldCls}>
        <Label className={lblCls}>Check every</Label>
        <Select
          value={draft.evaluateEvery}
          onValueChange={(v) => onChange({ evaluateEvery: v ?? "1m" })}
        >
          <SelectTrigger>
            <SelectValue placeholder="Every" />
          </SelectTrigger>
          <SelectContent>
            {EVERY_DURATIONS.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

/** The `/alert-rules/preview` result: current value, would-fire, rendered message. */
export function RulePreviewCard({
  preview,
  channelLabel,
}: {
  preview: AlertRulePreview;
  /** which channel's template was rendered; null = the default message */
  channelLabel: string | null;
}) {
  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2 text-xs space-y-1",
        preview.error
          ? "border-destructive/40 bg-destructive/5"
          : preview.wouldFire
            ? "border-amber-500/40 bg-amber-500/5"
            : "border-emerald-500/40 bg-emerald-500/5",
      )}
    >
      {preview.error ? (
        <p className="text-destructive">Could not evaluate: {preview.error}</p>
      ) : (
        <p className={preview.wouldFire ? "text-amber-500" : "text-emerald-500"}>
          {preview.wouldFire ? (
            <AlertTriangle className="h-3 w-3 inline mr-1" />
          ) : (
            <CheckCircle2 className="h-3 w-3 inline mr-1" />
          )}
          Current value <span className="font-mono">{preview.value}</span> —{" "}
          {preview.wouldFire ? "would fire now" : "below the threshold"}
        </p>
      )}
      <div className="pt-1">
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
          Message {channelLabel ? `· ${channelLabel}` : "· default"}
          {preview.sampled && " (sample values)"}
        </div>
        <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[11px] text-foreground/90">
          {preview.message}
        </pre>
      </div>
    </div>
  );
}

/** Channels, each with its own message template, preset picker and var palette. */
export function RuleNotifyEditor({
  draft,
  onChange,
  activeChannel,
  onActiveChannel,
  onPreview,
  previewing,
}: {
  draft: BaseRuleDraft;
  onChange: (patch: Partial<BaseRuleDraft>) => void;
  activeChannel: number | null;
  onActiveChannel: (index: number | null) => void;
  onPreview: (index: number) => void;
  previewing: boolean;
}) {
  const channelSources = useChannelSources();
  const [showVars, setShowVars] = useState(false);
  const templateRefs = useRef<Record<number, HTMLTextAreaElement | null>>({});

  const setChannel = (i: number, patch: Partial<AlertChannel>) =>
    onChange({ channels: draft.channels.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  /** Insert a {{var}} at the cursor of the channel's template box. */
  function insertVar(channelIndex: number, path: string) {
    const token = `{{${path}}}`;
    const el = templateRefs.current[channelIndex];
    const current = draft.channels[channelIndex]?.template ?? "";
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    const next = current.slice(0, start) + token + current.slice(end);
    setChannel(channelIndex, { template: next });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <div className="space-y-3 rounded-lg border border-border/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label className={lblCls}>Notify</Label>
          <p className="text-[11px] text-muted-foreground/70">
            Every integration listed gets the message when this rule fires and again when it
            resolves.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-xs shrink-0"
          disabled={channelSources.items.length === 0 || draft.channels.length >= 20}
          onClick={() =>
            onChange({
              channels: [
                ...draft.channels,
                {
                  sourceId:
                    channelSources.items.find((s) => !draft.channels.some((c) => c.sourceId === s.id))
                      ?.id ??
                    channelSources.items[0]?.id ??
                    "",
                },
              ],
            })
          }
        >
          <Plus className="h-3 w-3 mr-1" />
          Add integration
        </Button>
      </div>

      {channelSources.items.length === 0 && (
        <p className="text-[11px] text-amber-500">
          No notification connectors configured — add a Telegram, Slack, email or webhook connector
          under Integrations first.
        </p>
      )}

      {draft.channels.length === 0 && channelSources.items.length > 0 && (
        <p className="text-[11px] text-muted-foreground/70">
          No integration yet — the rule will still fire and show up in Alerts, but nothing gets sent.
        </p>
      )}

      {draft.channels.map((channel, i) => {
        const template = channel.template ?? "";
        const unknown = template ? unknownVars(template) : [];
        return (
          <div key={i} className="space-y-2 rounded-md border border-border/60 bg-muted/20 p-2.5">
            <div className="flex items-center gap-2">
              <Select
                value={channel.sourceId || null}
                onValueChange={(v) => setChannel(i, { sourceId: v ?? "" })}
              >
                <SelectTrigger className="h-8 text-xs flex-1">
                  <SelectValue placeholder="Integration" />
                </SelectTrigger>
                <SelectContent>
                  {channelSources.items.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} · {s.type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={() => onChange({ channels: draft.channels.filter((_, j) => j !== i) })}
              >
                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <Label className={lblCls}>Message</Label>
              <div className="flex items-center gap-1">
                <Select
                  // stays empty: picking a preset writes the template rather
                  // than selecting a value
                  value=""
                  onValueChange={(v) => {
                    const preset = ALERT_TEMPLATE_PRESETS.find((p) => p.label === v);
                    if (preset) setChannel(i, { template: preset.template });
                  }}
                >
                  <SelectTrigger className="h-7 w-28 text-[11px]">
                    <SelectValue placeholder="Preset" />
                  </SelectTrigger>
                  <SelectContent>
                    {ALERT_TEMPLATE_PRESETS.map((p) => (
                      <SelectItem key={p.label} value={p.label}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px]"
                  onClick={() => {
                    onActiveChannel(i);
                    setShowVars((v) => !(v && activeChannel === i));
                  }}
                >
                  Parameters
                  <ChevronDown
                    className={cn(
                      "h-3 w-3 ml-1 transition-transform",
                      showVars && activeChannel === i && "rotate-180",
                    )}
                  />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px]"
                  onClick={() => onPreview(i)}
                  disabled={previewing}
                >
                  Preview
                </Button>
              </div>
            </div>

            <Textarea
              ref={(el) => {
                templateRefs.current[i] = el;
              }}
              value={template}
              rows={3}
              className="font-mono text-[11px]"
              placeholder={
                "Leave empty for the default message, or write your own with {{value}}, {{rule.name}}, …"
              }
              onFocus={() => onActiveChannel(i)}
              onChange={(e) => setChannel(i, { template: e.target.value })}
            />

            {unknown.length > 0 && (
              <p className="text-[11px] text-amber-500">
                Unknown parameter{unknown.length > 1 ? "s" : ""}: {unknown.join(", ")} — these render
                as empty text.
              </p>
            )}

            {showVars && activeChannel === i && (
              <div className="rounded-md border border-border/60 bg-background p-2 space-y-2 max-h-64 overflow-y-auto">
                {ALERT_TEMPLATE_VARS.map((group) => (
                  <div key={group.label}>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                      {group.label}
                    </div>
                    <div className="space-y-0.5">
                      {group.vars.map((v) => (
                        <button
                          key={v.path}
                          type="button"
                          className="w-full text-left grid grid-cols-[10rem_1fr_auto] items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60"
                          onClick={() => insertVar(i, v.path)}
                          title={`Insert {{${v.path}}}`}
                        >
                          <code className="text-[11px] font-mono text-primary">{`{{${v.path}}}`}</code>
                          <span className="text-[11px] text-muted-foreground truncate">
                            {v.description}
                          </span>
                          <span className="text-[10px] text-muted-foreground/60 font-mono truncate max-w-[8rem]">
                            {v.sample}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Auto-resolve, paused, escalation. */
export function RuleBehaviourEditor({
  draft,
  onChange,
  autoResolveLabel = "Auto-resolve when the value returns below the threshold",
  extra,
}: {
  draft: BaseRuleDraft;
  onChange: (patch: Partial<BaseRuleDraft>) => void;
  autoResolveLabel?: string;
  /** editor-specific behaviour rows, rendered above escalation */
  extra?: ReactNode;
}) {
  const channelSources = useChannelSources();

  const setEscalationChannel = (i: number, patch: Partial<AlertChannel>) =>
    onChange({
      escalationChannels: draft.escalationChannels.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    });

  return (
    <div className="space-y-3 rounded-lg border border-border/60 p-3">
      <Label className={lblCls}>Behaviour</Label>

      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 accent-primary"
          checked={draft.autoResolve}
          onChange={(e) => onChange({ autoResolve: e.target.checked })}
        />
        <span>
          {autoResolveLabel}
          <span className="block text-[11px] text-muted-foreground/70">
            Off means someone has to resolve the alert by hand.
          </span>
        </span>
      </label>

      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 accent-primary"
          checked={draft.enabled}
          onChange={(e) => onChange({ enabled: e.target.checked })}
        />
        <span>
          Rule is active
          <span className="block text-[11px] text-muted-foreground/70">
            A paused rule keeps its config but is never evaluated.
          </span>
        </span>
      </label>

      {extra}

      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 accent-primary"
          checked={draft.openIncident}
          onChange={(e) => onChange({ openIncident: e.target.checked })}
        />
        <span>
          Open an incident when this fires
          <span className="block text-[11px] text-muted-foreground/70">
            A support case of type incident, linked to the alert. Firing again while it is open adds
            to the same case instead of opening another.
          </span>
        </span>
      </label>

      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          className="mt-0.5 accent-primary"
          checked={draft.escalationEnabled}
          onChange={(e) => onChange({ escalationEnabled: e.target.checked })}
        />
        <span>
          Escalate if nobody acknowledges
          <span className="block text-[11px] text-muted-foreground/70">
            Sends once more, to different integrations, after a delay.
          </span>
        </span>
      </label>

      {draft.escalationEnabled && (
        <div className="space-y-2 pl-6">
          <div className="flex items-center gap-2">
            <Label className={lblCls}>After</Label>
            <Input
              className="h-8 w-20 text-xs"
              value={draft.escalationAfterMinutes}
              inputMode="numeric"
              onChange={(e) => onChange({ escalationAfterMinutes: e.target.value })}
            />
            <span className="text-xs text-muted-foreground">minutes</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs ml-auto"
              disabled={channelSources.items.length === 0}
              onClick={() =>
                onChange({
                  escalationChannels: [
                    ...draft.escalationChannels,
                    { sourceId: channelSources.items[0]?.id ?? "" },
                  ],
                })
              }
            >
              <Plus className="h-3 w-3 mr-1" />
              Add
            </Button>
          </div>
          {draft.escalationChannels.map((channel, i) => (
            <div key={i} className="flex items-center gap-2">
              <Select
                value={channel.sourceId || null}
                onValueChange={(v) => setEscalationChannel(i, { sourceId: v ?? "" })}
              >
                <SelectTrigger className="h-8 text-xs flex-1">
                  <SelectValue placeholder="Integration" />
                </SelectTrigger>
                <SelectContent>
                  {channelSources.items.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} · {s.type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={() =>
                  onChange({ escalationChannels: draft.escalationChannels.filter((_, j) => j !== i) })
                }
              >
                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
              </Button>
            </div>
          ))}
          {draft.escalationChannels.length === 0 && (
            <p className="text-[11px] text-amber-500">
              Pick at least one integration to escalate to.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── O4 — transitions ────────────────────────────────────────────────────────

const statusTone: Record<string, string> = {
  ok: "border-emerald-500/60 text-emerald-500",
  warning: "border-amber-500/60 text-amber-500",
  pending: "border-amber-500/60 text-amber-500",
  firing: "border-destructive/60 text-destructive",
};

function when(iso: string): string {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h ago`;
  return d.toLocaleDateString();
}

/** How a saved rule's status changed — the stored history, newest first. */
export function RuleTransitionsStrip({ ruleId }: { ruleId: string }) {
  const q = useAlertRuleTransitions(ruleId, 20);
  const items = q.data?.items ?? [];
  return (
    <div className="space-y-2 rounded-lg border border-border/60 p-3">
      <Label className={cn(lblCls, "flex items-center gap-1.5")}>
        <History className="h-3.5 w-3.5" />
        Recent state changes
      </Label>
      {q.isLoading ? (
        <p className="text-[11px] text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          No changes yet — this rule has stayed in one state since it was saved.
        </p>
      ) : (
        <ol className="space-y-1">
          {items.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className={cn("rounded border px-1.5 py-0.5 font-mono", statusTone[t.from])}>{t.from}</span>
              <span className="text-muted-foreground">→</span>
              <span className={cn("rounded border px-1.5 py-0.5 font-mono", statusTone[t.to])}>{t.to}</span>
              <span className="text-muted-foreground tabular-nums">
                {t.value === null ? "resolved by hand" : `value ${t.value}${t.threshold !== null ? ` · threshold ${t.threshold}` : ""}`}
              </span>
              <span className="ml-auto text-muted-foreground">{when(t.at)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
