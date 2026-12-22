"use client";

// docs/CI.md — an alert rule over CI health: success rate dropped, builds are
// failing, jobs turned broken or flaky, runners are queueing, or jobs got slower.
// The numbers come from the same functions `/ci` draws with, so a rule never
// disagrees with the chart it was written from. Identity, timing, channels and
// behaviour are the shared rule pieces (`rule-shared`).

import { useMemo, useState } from "react";
import { Loader2, Wand2, Workflow } from "lucide-react";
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
import { useCiJobs } from "@/hooks/api/useCi";
import { useProjects } from "@/hooks/api/usePipelines";
import { windowFor } from "@/components/ci/shared";
import type { AlertOperator, AlertRule, AlertRulePreview, CiAlertCheck, CiAlertHealth, CreateAlertRuleInput } from "@/lib/api/endpoints/alerts";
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

const CHECKS: Record<CiAlertCheck, { label: string; unit: string; threshold: string; operator: AlertOperator; says: string }> = {
  "success-rate": {
    label: "Success rate is below",
    unit: "%",
    threshold: "90",
    operator: "<",
    says: "Share of finished job executions that passed. Canceled ones do not count. A window with no runs is an evaluation error, never 0%.",
  },
  failures: {
    label: "Failed executions are more than",
    unit: "failures",
    threshold: "0",
    operator: ">",
    says: "Counts job executions that ended in an error inside the window. A quiet window is a real 0.",
  },
  "unhealthy-jobs": {
    label: "Jobs that are broken or flaky are more than",
    unit: "jobs",
    threshold: "0",
    operator: ">",
    says: "The same verdict the Jobs table shows: flaky needs evidence on the same commit, broken means it failed without passing on a re-run.",
  },
  "p95-queue": {
    label: "p95 queue time is above",
    unit: "seconds",
    threshold: "120",
    operator: ">",
    says: "How long a build waited for a runner before any job started, at the 95th percentile.",
  },
  "duration-regression": {
    label: "Median duration is slower than the previous window by more than",
    unit: "%",
    threshold: "20",
    operator: ">",
    says: "Median job duration against the window of equal length just before it. Without runs in both, the rule says so instead of reading as fine.",
  },
};

const HEALTH_OPTIONS: { value: CiAlertHealth; label: string }[] = [
  { value: "broken", label: "Broken" },
  { value: "flaky", label: "Flaky" },
  { value: "degraded", label: "Degraded" },
  { value: "possible_flake", label: "Possible flake" },
];

const WINDOWS = ["1h", "6h", "24h", "72h", "168h", "336h"];
const WINDOW_LABEL: Record<string, string> = { "1h": "1 hour", "6h": "6 hours", "24h": "24 hours", "72h": "3 days", "168h": "7 days", "336h": "14 days" };
const ANY = "__any__";

interface Draft extends BaseRuleDraft {
  check: CiAlertCheck;
  projectId: string;
  jobId: string;
  window: string;
  health: CiAlertHealth[];
}

export interface CiAlertPreset {
  projectId?: string;
  jobId?: string;
  jobName?: string;
}

function draftFromRule(rule: AlertRule | null, preset: CiAlertPreset | undefined): Draft {
  const query = rule?.condition?.query;
  const ci = query?.kind === "ci" ? query : null;
  const check = ci?.check ?? (preset?.jobId ? "unhealthy-jobs" : "success-rate");
  return {
    ...baseDraftFromRule(rule, {
      threshold: CHECKS[check].threshold,
      severity: "warning",
      name: preset?.jobName ? `${preset.jobName} is broken or flaky` : undefined,
    }),
    check,
    projectId: ci?.projectId ?? preset?.projectId ?? "",
    jobId: ci?.jobId ?? preset?.jobId ?? "",
    window: ci?.window ?? (check === "unhealthy-jobs" || check === "duration-regression" ? "168h" : "24h"),
    health: ci?.health ?? ["broken", "flaky"],
    // counts move one run at a time, and a rate's "close" is the threshold itself
    warningEnabled: false,
    warningThreshold: "",
  };
}

export function CiAlertRuleSheet({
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
  /** creating from a job's drawer on CI health */
  preset?: CiAlertPreset;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFromRule(rule, preset));
  const [preview, setPreview] = useState<AlertRulePreview | null>(null);
  const [activeChannel, setActiveChannel] = useState<number | null>(null);

  const projects = useProjects({ limit: 100 }).data?.items ?? [];
  const jobWindow = useMemo(() => windowFor("30d"), []);
  const jobs = useCiJobs({ ...jobWindow, projectId: draft.projectId || undefined }).data?.items ?? [];
  const jobOptions = draft.projectId ? jobs.filter((j) => j.projectId === draft.projectId) : [];
  const create = useCreateAlertRule();
  const update = useUpdateAlertRule();
  const previewRule = usePreviewAlertRule();
  const channelSources = useChannelSources();

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const meta = CHECKS[draft.check];
  const project = projects.find((p) => p.id === draft.projectId);
  const jobName = jobOptions.find((j) => j.jobId === draft.jobId)?.jobName ?? preset?.jobName ?? draft.jobId;
  const noHealth = draft.check === "unhealthy-jobs" && draft.health.length === 0;
  const canSave = baseDraftValid(draft) && !noHealth && !create.isPending && !update.isPending;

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
          kind: "ci",
          check: draft.check,
          ...(draft.projectId ? { projectId: draft.projectId } : {}),
          ...(draft.projectId && draft.jobId ? { jobId: draft.jobId } : {}),
          window: draft.window,
          ...(draft.check === "unhealthy-jobs" ? { health: draft.health } : {}),
        },
        operator: meta.operator,
        threshold: Number(draft.threshold),
        forDuration: draft.forDuration,
        evaluateEvery: draft.evaluateEvery,
      },
      ...baseRuleBody(draft),
      labels: {
        ...(rule?.labels ?? {}),
        ci: draft.check,
        ...(project ? { pipeline: project.name } : {}),
        ...(draft.projectId && draft.jobId ? { job: jobName } : {}),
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

  const busy = create.isPending || update.isPending;
  const subject = draft.projectId && draft.jobId ? `job "${jobName}" in ${project?.name ?? "this pipeline"}` : project ? `pipeline ${project.name}` : "every pipeline";
  const summary = `${meta.label.toLowerCase()} ${draft.threshold || "?"} ${meta.unit} — ${subject}, last ${WINDOW_LABEL[draft.window] ?? draft.window}`;

  return (
    <RuleSheet open={open} onOpenChange={onOpenChange}>
      <RuleSheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{rule ? "Edit CI health rule" : "New CI health rule"}</SheetTitle>
          <SheetDescription>
            Fires on what CI health measures from pipeline runs — the same numbers the CI health page shows.
          </SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader title="Rule" meta={<StatusPill status={severityStatus[draft.severity]}>{draft.severity}</StatusPill>} />
            <RuleIdentityFields draft={draft} onChange={set} namePlaceholder="Main branch CI is failing" />
          </div>

          <div className={sectionCls}>
            <RuleSectionHeader
              title="Condition"
              meta="CI health"
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0 text-xs"
                  onClick={() => runPreview(activeChannel)}
                  disabled={previewRule.isPending || noHealth}
                >
                  {previewRule.isPending ? <Loader2 className="mr-1 size-3 animate-spin" /> : <Wand2 className="mr-1 size-3" />}
                  Evaluate now
                </Button>
              }
            />
            <p className="truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 tabular-nums text-xs text-muted-foreground">{summary}</p>

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>Pipeline</Label>
                <Select value={draft.projectId || ANY} onValueChange={(v) => set({ projectId: !v || v === ANY ? "" : v, jobId: "" })}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>{(v: string) => (v === ANY ? "Every pipeline" : (projects.find((p) => p.id === v)?.name ?? "A pipeline that no longer exists"))}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY} className="text-xs">
                      Every pipeline
                    </SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={fieldCls}>
                <Label className={lblCls}>Job</Label>
                <Select value={draft.jobId || ANY} onValueChange={(v) => set({ jobId: !v || v === ANY ? "" : v })} disabled={!draft.projectId}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>{(v: string) => (v === ANY ? (draft.projectId ? "Every job" : "Pick a pipeline first") : jobName)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY} className="text-xs">
                      Every job
                    </SelectItem>
                    {draft.jobId && !jobOptions.some((j) => j.jobId === draft.jobId) && (
                      <SelectItem value={draft.jobId} className="text-xs">
                        {jobName}
                      </SelectItem>
                    )}
                    {jobOptions.map((j) => (
                      <SelectItem key={j.jobId} value={j.jobId} className="text-xs">
                        {j.jobName}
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
                  const check = (v ?? "success-rate") as CiAlertCheck;
                  // each check measures something else, so the old number means nothing for the new one
                  set({ check, threshold: CHECKS[check].threshold });
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue>{(v: CiAlertCheck) => CHECKS[v]?.label ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CHECKS) as CiAlertCheck[]).map((check) => (
                    <SelectItem key={check} value={check} className="text-xs">
                      {CHECKS[check].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-fg-subtle">{meta.says}</p>
            </div>

            {draft.check === "unhealthy-jobs" && (
              <div className={fieldCls}>
                <Label className={lblCls}>Count jobs that are</Label>
                <div className="flex flex-wrap gap-1.5">
                  {HEALTH_OPTIONS.map((o) => {
                    const on = draft.health.includes(o.value);
                    return (
                      <Button
                        key={o.value}
                        type="button"
                        size="sm"
                        variant={on ? "default" : "outline"}
                        aria-pressed={on}
                        className="h-7 text-xs"
                        onClick={() => set({ health: on ? draft.health.filter((h) => h !== o.value) : [...draft.health, o.value] })}
                      >
                        {o.label}
                      </Button>
                    );
                  })}
                </div>
                {noHealth && <p className="text-[11px] text-error">Pick at least one.</p>}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className={fieldCls}>
                <Label className={lblCls}>{meta.operator === "<" ? "Below" : "More than"}</Label>
                <div className="flex items-center gap-2">
                  <Input className="h-8 text-xs tabular-nums" inputMode="decimal" value={draft.threshold} onChange={(e) => set({ threshold: e.target.value })} />
                  <span className="shrink-0 text-xs text-fg-subtle">{meta.unit}</span>
                </div>
              </div>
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
          <RuleBehaviourEditor draft={draft} onChange={set} autoResolveLabel="Auto-resolve when CI health is back within the limit" />

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <Workflow className="size-3.5 text-fg-subtle" />
            Tagged
            <Pill className="tabular-nums text-[11px]">ci={draft.check}</Pill>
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
