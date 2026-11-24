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

import { useTrackerConnectors } from "@/hooks/api/useTrackers";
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
import { Pill, StatusDot, StatusPill, type Status } from "@/components/ops";
import { useDataSources } from "@/hooks/api/useDataSources";
import {
  ALERT_OPERATORS,
  OPERATOR_WORDS,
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

/** Severity as a state tone: critical → error, warning → warn, info → info. */
export const severityStatus: Record<Severity, Status> = {
  critical: "error",
  warning: "warn",
  info: "info",
};

/** Tinted chip classes — still usable on an outline `Badge` by callers that have one. */
export const severityTone: Record<Severity, string> = {
  critical: "border-transparent bg-error/12 text-error",
  warning: "border-transparent bg-warn/12 text-warn",
  info: "border-transparent bg-info/12 text-info",
};

/** Rule state (ok · warning · pending · firing) as a state tone. */
export function ruleStateStatus(state: string | null | undefined): Status {
  switch (state) {
    case "ok":
      return "ok";
    case "warning":
      return "warn";
    case "pending":
      return "info";
    case "firing":
      return "error";
    default:
      return "neutral";
  }
}

export const fieldCls = "space-y-1.5";
export const lblCls = "text-[11px] font-normal text-fg-subtle";
/** Help / hint line under a field. */
export const helpCls = "text-[11px] text-fg-subtle";
/** Plain-case group heading inside a form section. */
export const eyebrowCls = "tabular-nums text-[11px] font-medium text-fg-subtle";
/** Nested form section surface. */
export const sectionCls = "space-y-3 rounded-lg border border-border bg-elev-2 p-3.5";

/** Section header: 13px title left, optional tabular meta / actions right. */
export function RuleSectionHeader({
  title,
  help,
  meta,
  actions,
  icon,
}: {
  title: ReactNode;
  help?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[13px] font-medium text-foreground">
          {icon && <span className="shrink-0 text-fg-subtle [&_svg]:size-4">{icon}</span>}
          {title}
        </p>
        {help && <p className={cn(helpCls, "mt-0.5")}>{help}</p>}
      </div>
      {(meta != null || actions) && (
        <div className="flex shrink-0 items-center gap-2">
          {meta != null && <span className="tabular-nums text-[11px] text-fg-subtle">{meta}</span>}
          {actions}
        </div>
      )}
    </div>
  );
}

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
  /** TRACKER_SYNC §6.3 — tracker connectors the incident also gets a record in */
  incidentTrackerIds: string[];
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
    incidentTrackerIds: rule?.condition?.incidentTrackers?.map((t) => t.connectorId) ?? [],
  };
}

/** O4 — the condition keys every editor shares: spread into `condition`. */
export function baseConditionExtras(draft: BaseRuleDraft): {
  warning?: { threshold: number };
  openIncident?: boolean;
  incidentTrackers?: Array<{ connectorId: string }>;
} {
  return {
    ...(draft.warningEnabled && draft.warningThreshold.trim() !== ""
      ? { warning: { threshold: Number(draft.warningThreshold) } }
      : {}),
    ...(draft.openIncident ? { openIncident: true } : {}),
    // a tracker record belongs to the incident: without one there is nothing to open it for
    ...(draft.openIncident && draft.incidentTrackerIds.length > 0
      ? { incidentTrackers: draft.incidentTrackerIds.map((connectorId) => ({ connectorId })) }
      : {}),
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
  if (draft.operator === "==" || draft.operator === "!=") return `"${OPERATOR_WORDS[draft.operator]}" has no direction to warn before.`;
  if (!Number.isFinite(t)) return null;
  const rising = draft.operator === ">" || draft.operator === ">=";
  if (rising ? w >= t : w <= t) return `With "${OPERATOR_WORDS[draft.operator]} ${t}" the warning must be ${rising ? "below" : "above"} ${t}.`;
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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className={cn(fieldCls, "sm:col-span-2")}>
          <Label className={lblCls}>Rule name</Label>
          <Input
            className="text-[13px]"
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
                  <span className="inline-flex items-center gap-2">
                    <StatusDot status={severityStatus[s]} />
                    {s}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className={fieldCls}>
        <Label className={lblCls}>Description (optional)</Label>
        <Input
          className="text-[13px]"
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
  scale,
  below,
}: {
  draft: BaseRuleDraft;
  onChange: (patch: Partial<BaseRuleDraft>) => void;
  /** rendered under the threshold box — e.g. "%" or "ms" */
  unit?: string;
  /** O4 — the condition kind has a scale, so an earlier warning threshold means something */
  allowWarning?: boolean;
  /**
   * How the number is TYPED. `factor` converts stored → shown, so a 0–1 share is
   * typed as 80 % and stored as 0.8; `suffix` sits inside the box; `hint` says the range.
   */
  scale?: { factor: number; suffix: string; hint: string };
  /** under the hint: the current value, a "did you mean" — whatever the caller knows */
  below?: ReactNode;
}) {
  const problem = allowWarning ? warningProblem(draft) : null;
  const factor = scale?.factor ?? 1;
  const shown = (stored: string) => {
    if (factor === 1 || stored.trim() === "") return stored;
    const n = Number(stored);
    return Number.isFinite(n) ? String(Number((n * factor).toFixed(6))) : stored;
  };
  const stored = (typed: string) => {
    if (factor === 1 || typed.trim() === "") return typed;
    const n = Number(typed);
    return Number.isFinite(n) ? String(Number((n / factor).toFixed(8))) : typed;
  };
  const suffix = scale?.suffix ?? "";
  return (
    <>
      <div className={fieldCls}>
        <Label className={lblCls}>When it</Label>
        <Select
          value={draft.operator}
          onValueChange={(v) => onChange({ operator: (v as AlertOperator) ?? ">" })}
        >
          <SelectTrigger className="text-xs">
            <SelectValue placeholder="Pick a comparison" />
          </SelectTrigger>
          <SelectContent>
            {ALERT_OPERATORS.map((o) => (
              <SelectItem key={o} value={o}>
                {OPERATOR_WORDS[o]}
                <span className="ml-1.5 tabular-nums text-[11px] text-fg-subtle">{o}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className={fieldCls}>
        <Label className={lblCls}>Threshold</Label>
        <ScaledInput
          value={shown(draft.threshold)}
          suffix={suffix}
          placeholder={suffix === "%" ? "80" : "100"}
          onChange={(v) => onChange({ threshold: stored(v) })}
        />
        {scale ? <p className={helpCls}>{scale.hint}</p> : unit && <p className={helpCls}>{unit}</p>}
        {below}
      </div>
      {allowWarning && (
        <div className={cn(fieldCls, "col-span-full")}>
          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              className="size-3.5 accent-primary"
              checked={draft.warningEnabled}
              onChange={(e) => onChange({ warningEnabled: e.target.checked })}
            />
            Warn earlier
            <span className="text-[11px] text-fg-subtle">
              — one heads-up through the same integrations; no alert is raised
            </span>
          </label>
          {draft.warningEnabled && (
            <div className="flex flex-wrap items-center gap-2 pl-6">
              <span className="text-xs text-muted-foreground">when it {OPERATOR_WORDS[draft.operator]}</span>
              <ScaledInput
                className="h-8 w-32"
                value={shown(draft.warningThreshold)}
                suffix={suffix}
                placeholder="80"
                onChange={(v) => onChange({ warningThreshold: stored(v) })}
              />
              {problem && <span className="text-[11px] text-warn">{problem}</span>}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/**
 * A number box with its unit INSIDE it, so "80" is never read without "%". Holds
 * its own text while typing: "0." or "8" must not be reformatted mid-keystroke.
 */
export function ScaledInput({
  value,
  suffix,
  placeholder,
  className,
  onChange,
}: {
  value: string;
  suffix: string;
  placeholder?: string;
  className?: string;
  onChange: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  const display = focused ? text : value;
  return (
    <div className={cn("relative", className)}>
      <Input
        className={cn("h-full tabular-nums text-xs", suffix && "pr-16")}
        value={display}
        inputMode="decimal"
        placeholder={placeholder}
        onFocus={() => {
          setText(value);
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
          {suffix}
        </span>
      )}
    </div>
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
          <SelectTrigger className="tabular-nums text-xs">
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
          <SelectTrigger className="tabular-nums text-xs">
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
    <div className="space-y-2 rounded-md border border-border bg-elev-2 px-3 py-2.5 text-xs">
      {preview.error ? (
        <p className="flex items-center gap-2 text-muted-foreground">
          <StatusPill status="error">error</StatusPill>
          <span className="min-w-0 break-words">Could not evaluate: {preview.error}</span>
        </p>
      ) : (
        <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
          {preview.wouldFire ? (
            <AlertTriangle className="size-3.5 shrink-0 text-warn" />
          ) : (
            <CheckCircle2 className="size-3.5 shrink-0 text-ok" />
          )}
          <span>
            Current value{" "}
            <span className="tabular-nums text-foreground">{preview.value}</span> —{" "}
            {preview.wouldFire ? "would fire now" : "below the threshold"}
          </span>
          <StatusPill status={preview.wouldFire ? "warn" : "ok"} className="ml-auto">
            {preview.wouldFire ? "would fire" : "ok"}
          </StatusPill>
        </p>
      )}
      <div className="border-t border-border pt-2">
        <div className={eyebrowCls}>
          Message {channelLabel ? `· ${channelLabel}` : "· default"}
          {preview.sampled && " (sample values)"}
        </div>
        <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-muted-foreground">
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
    <div className={sectionCls}>
      <RuleSectionHeader
        title="Notify"
        help="Every integration listed gets the message when this rule fires and again when it resolves."
        meta={<span className="tabular-nums">{draft.channels.length} / 20</span>}
        actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 shrink-0 text-xs"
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
          <Plus className="mr-1 size-3" />
          Add integration
        </Button>
        }
      />

      {channelSources.items.length === 0 && (
        <p className="text-[11px] text-warn">
          No notification connectors configured — add a Telegram, Slack, email or webhook connector
          under Integrations first.
        </p>
      )}

      {draft.channels.length === 0 && channelSources.items.length > 0 && (
        <p className={helpCls}>
          No integration yet — the rule will still fire and show up in Alerts, but nothing gets sent.
        </p>
      )}

      {draft.channels.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {draft.channels.map((c, i) => (
            <Pill key={i} className="tabular-nums text-[11px]">
              {c.sourceId ? channelSources.name(c.sourceId) : "unset"}
            </Pill>
          ))}
        </div>
      )}

      {draft.channels.map((channel, i) => {
        const template = channel.template ?? "";
        const unknown = template ? unknownVars(template) : [];
        return (
          <div key={i} className="space-y-2 rounded-md border border-border bg-card p-2.5">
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
                <Trash2 className="size-3.5 text-fg-subtle" />
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={eyebrowCls}>Message</span>
              <div className="flex flex-wrap items-center gap-1">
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
                      "ml-1 size-3 text-fg-subtle transition-transform",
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
              className="bg-elev-2 font-mono text-xs"
              placeholder={
                "Leave empty for the default message, or write your own with {{value}}, {{rule.name}}, …"
              }
              onFocus={() => onActiveChannel(i)}
              onChange={(e) => setChannel(i, { template: e.target.value })}
            />

            {unknown.length > 0 && (
              <p className="text-[11px] text-warn">
                Unknown parameter{unknown.length > 1 ? "s" : ""}: {unknown.join(", ")} — these render
                as empty text.
              </p>
            )}

            {showVars && activeChannel === i && (
              <div className="max-h-64 space-y-2 overflow-y-auto rounded-md border border-border bg-elev-2 p-2">
                {ALERT_TEMPLATE_VARS.map((group) => (
                  <div key={group.label}>
                    <div className={cn(eyebrowCls, "mb-1 px-1.5")}>
                      {group.label}
                    </div>
                    <div className="space-y-0.5">
                      {group.vars.map((v) => (
                        <button
                          key={v.path}
                          type="button"
                          className="grid w-full grid-cols-1 items-center gap-x-2 gap-y-0.5 rounded-md sm:grid-cols-[10rem_1fr_auto] sm:gap-2 px-1.5 py-1 text-left transition-colors hover:bg-elev-3"
                          onClick={() => insertVar(i, v.path)}
                          title={`Insert {{${v.path}}}`}
                        >
                          <code className="font-mono text-[11px] text-foreground">{`{{${v.path}}}`}</code>
                          <span className="truncate text-[11px] text-muted-foreground">
                            {v.description}
                          </span>
                          <span className="hidden max-w-[8rem] truncate tabular-nums text-[11px] text-fg-subtle sm:block">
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
    <div className={sectionCls}>
      <RuleSectionHeader title="Behaviour" />

      <label className="flex items-start gap-2 text-xs text-foreground">
        <input
          type="checkbox"
          className="mt-0.5 size-3.5 accent-primary"
          checked={draft.autoResolve}
          onChange={(e) => onChange({ autoResolve: e.target.checked })}
        />
        <span>
          {autoResolveLabel}
          <span className="mt-0.5 block text-[11px] text-fg-subtle">
            Off means someone has to resolve the alert by hand.
          </span>
        </span>
      </label>

      <label className="flex items-start gap-2 text-xs text-foreground">
        <input
          type="checkbox"
          className="mt-0.5 size-3.5 accent-primary"
          checked={draft.enabled}
          onChange={(e) => onChange({ enabled: e.target.checked })}
        />
        <span>
          Rule is active
          <span className="mt-0.5 block text-[11px] text-fg-subtle">
            A paused rule keeps its config but is never evaluated.
          </span>
        </span>
      </label>

      {extra}

      <label className="flex items-start gap-2 text-xs text-foreground">
        <input
          type="checkbox"
          className="mt-0.5 size-3.5 accent-primary"
          checked={draft.openIncident}
          onChange={(e) => onChange({ openIncident: e.target.checked })}
        />
        <span>
          Open an incident when this fires
          <span className="mt-0.5 block text-[11px] text-fg-subtle">
            A support case of type incident, linked to the alert. Firing again while it is open adds
            to the same case instead of opening another.
          </span>
        </span>
      </label>

      <IncidentTrackers
        enabled={draft.openIncident}
        value={draft.incidentTrackerIds}
        onChange={(incidentTrackerIds) => onChange({ incidentTrackerIds })}
      />

      <label className="flex items-start gap-2 text-xs text-foreground">
        <input
          type="checkbox"
          className="mt-0.5 size-3.5 accent-primary"
          checked={draft.escalationEnabled}
          onChange={(e) => onChange({ escalationEnabled: e.target.checked })}
        />
        <span>
          Escalate if nobody acknowledges
          <span className="mt-0.5 block text-[11px] text-fg-subtle">
            Sends once more, to different integrations, after a delay.
          </span>
        </span>
      </label>

      {draft.escalationEnabled && (
        <div className="space-y-2 border-l border-border pl-5 ml-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Label className={lblCls}>After</Label>
            <Input
              className="h-8 w-20 tabular-nums text-xs"
              value={draft.escalationAfterMinutes}
              inputMode="numeric"
              onChange={(e) => onChange({ escalationAfterMinutes: e.target.value })}
            />
            <span className="text-xs text-fg-subtle">minutes</span>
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
              <Plus className="mr-1 size-3" />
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
                <Trash2 className="size-3.5 text-fg-subtle" />
              </Button>
            </div>
          ))}
          {draft.escalationChannels.length === 0 && (
            <p className="text-[11px] text-warn">
              Pick at least one integration to escalate to.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── O4 — transitions ────────────────────────────────────────────────────────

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
    <div className={sectionCls}>
      <RuleSectionHeader
        title="Recent state changes"
        icon={<History />}
        meta={items.length > 0 ? <span className="tabular-nums">{items.length}</span> : undefined}
      />
      {q.isLoading ? (
        <p className={helpCls}>Loading…</p>
      ) : items.length === 0 ? (
        <p className={helpCls}>
          No changes yet — this rule has stayed in one state since it was saved.
        </p>
      ) : (
        <ol className="-mx-1 divide-y divide-border">
          {items.map((t) => (
            <li key={t.id} className="flex min-h-9 flex-wrap items-center gap-2 px-1 py-1 text-xs">
              <StatusPill status={ruleStateStatus(t.from)} className="w-[74px] justify-center">
                {t.from}
              </StatusPill>
              <span className="text-fg-subtle">→</span>
              <StatusPill status={ruleStateStatus(t.to)} className="w-[74px] justify-center">
                {t.to}
              </StatusPill>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {t.value === null ? "resolved by hand" : `value ${t.value}${t.threshold !== null ? ` · threshold ${t.threshold}` : ""}`}
              </span>
              <span className="ml-auto tabular-nums text-[11px] text-fg-subtle">{when(t.at)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * TRACKER_SYNC §6.3 — "Also open in…". One record per INCIDENT, never per alert: a
 * re-fire comments on the record it already has. Renders nothing until a tracker is
 * connected, and offers only connectors with a default target, because a rule has
 * nobody to ask where the record should go at 3am.
 */
function IncidentTrackers({ enabled, value, onChange }: { enabled: boolean; value: string[]; onChange: (ids: string[]) => void }) {
  const connectors = useTrackerConnectors().data?.items ?? [];
  if (connectors.length === 0) return null;
  const MAX = 3;
  return (
    <div className={enabled ? "ml-5.5 space-y-1.5" : "ml-5.5 space-y-1.5 opacity-50"}>
      <p className="text-[11px] text-fg-subtle">
        Also open in… {enabled ? "one record per incident; firing again comments on it." : "turn on the incident first."}
      </p>
      {connectors.map((c) => {
        const checked = value.includes(c.id);
        const usable = c.defaultTarget !== null;
        return (
          <label key={c.id} className="flex items-start gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              className="mt-0.5 size-3.5 accent-primary"
              disabled={!enabled || !usable || (!checked && value.length >= MAX)}
              checked={checked}
              onChange={(e) => onChange(e.target.checked ? [...value, c.id] : value.filter((id) => id !== c.id))}
            />
            <span>
              {c.name} <span className="text-fg-subtle">{c.label}</span>
              {!usable && (
                <span className="mt-0.5 block text-[11px] text-fg-subtle">
                  No default target — set one on the connector in Settings → Trackers.
                </span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
